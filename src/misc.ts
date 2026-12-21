import { parsedImpitFetch } from "./parsedFetch.ts"
import { encodeBase64Url } from "@std/encoding/base64url"
import mimeDB from "mime-db"

export type Result<T> = T | Error

export function tryCatch<T extends (...args: any[]) => any>(
  fn: T,
  ...args: Parameters<T>
): Result<ReturnType<T>> {
  try {
    return fn(...args)
  } catch (e) {
    return Error.isError(e) ? e : new Error(String(e))
  }
}

function randomURLSafeString(): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(16)))
}

export async function downloadGallery(urls: string[]): Promise<Result<File[]>> {
  const mediaBuffers = await Promise.all([...urls.map(downloadMedia)])
  if (mediaBuffers.some(Error.isError))
    return new Error(`failed to download gallery media:\n${mediaBuffers.filter(Error.isError).map((e, i) => `${i + 1}. ${e.message}`).join("\n")}`)
  return mediaBuffers as File[]
}

export async function downloadMedia(url: string): Promise<Result<File>> {
  const parsed = await parsedImpitFetch(url, "arrayBuffer", { headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,image/*,video/mp4,video/mpeg,video/webm,video/*" } })
  if (Error.isError(parsed)) return parsed
  const { data, response } = parsed

  const contentType = response.headers.get("content-type") ?? "unset"
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "unset"
  if (!/(?:image|video)\//i.test(mime))
    return new Error(`resp not image or video, content-type: ${contentType}`)

  const filetype = mimeDB[mime]?.extensions?.[0] ?? "jpg"
  return new File([data], `${randomURLSafeString()}.${filetype}`, { type: mime })
}
