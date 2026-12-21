import type { ImpitResponse, RequestInit as ImpitRequestInit } from "impit"
import type { Result } from "./misc.ts"
import { Impit } from "impit"
import { CookieJar } from "tough-cookie"
import FileCookieStore from "tough-cookie-file-store"
import { tryCatch } from "./misc.ts"

const store = new FileCookieStore("./cookies.txt")
const cookieJar = new CookieJar(store)
export const impit = new Impit({ browser: "chrome", cookieJar })

type ParseMethod = "arrayBuffer" | "bytes" | "text" | "json"
interface ParsedResult<T extends ParseMethod> {
  data: Awaited<ReturnType<ImpitResponse[T]>>
  response: ImpitResponse
}

export function parsedImpitFetch<T extends ParseMethod>(url: string, parseMethod: T, init?: ImpitRequestInit) {
  return parseFetchResponse(impit.fetch(url, init), parseMethod)
}

export function parsedFetch<T extends ParseMethod>(url: string, parseMethod: T, init?: RequestInit) {
  return parseFetchResponse(fetch(url, init), parseMethod)
}

function parseFetchResponse<T extends ParseMethod>(
  resp: Promise<ImpitResponse | Response>,
  parseMethod: T,
): Promise<Result<ParsedResult<T>>> {
  return resp
    .then(async (r) => {
      if (!r.ok) return getResponseError(r)
      return {
        data: await r[parseMethod](),
        response: r,
      } as ParsedResult<T>
    })
    .catch(normalizeError)
}

async function getResponseError(resp: ImpitResponse | Response): Promise<Error> {
  const baseMessage = `${resp.status} ${resp.statusText}`

  const respText = await resp
    .text()
    .then((t) => t.trim().replaceAll(/\s+/g, " "))
    .catch((_) => undefined)
  if (respText === undefined)
    return new Error(baseMessage)

  const respType = resp.headers.get("content-type") ?? ""

  let details = respText

  if (respType.includes("json")) {
    extractJsonMessage: {
      const respJson: Result<unknown> = tryCatch(JSON.parse, respText)
      if (Error.isError(respJson) || respJson === null || typeof respJson !== "object")
        break extractJsonMessage
      const respRecord = respJson as Record<string, unknown>
      const message = respRecord?.message ?? respRecord?.error ?? respRecord?.detail
      if (message === undefined)
        break extractJsonMessage

      if (typeof message === "string")
        details = message.trim()
      else
        details = JSON.stringify(message)
    }
  } else if (respType.includes("text/html") || /<html/i.test(respText)) {
    details = "[HTML Page]"
    const title = /<title[^>]*>([^<]+)<\/title>/i.exec(respText)?.[1]
    if (title !== undefined)
      details += ` - ${title.trim()}`
  }

  if (details.length > 100)
    details = `${details.slice(0, 100)}...`

  if (details.length === 0)
    return new Error(baseMessage)
  return new Error(`${baseMessage} - ${details}`)
}

function normalizeError(e: unknown): Error {
  const err = Error.isError(e) ? e : new Error(String(e))
  if (err.cause === undefined) return err

  const cause = err.cause
  let detail = ""
  if (cause instanceof AggregateError)
    detail = cause.errors.map((sub) => (Error.isError(sub) ? sub.message : String(sub))).join("; ")
  else {
    if (Error.isError(cause))
      detail = `${cause.message}${"code" in cause ? ` (${cause.code})` : ""}`
    else detail = String(cause)
  }

  return new Error(`${err.message} - ${detail}`, { cause })
}
