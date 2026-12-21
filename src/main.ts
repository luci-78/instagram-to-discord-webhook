import { assert } from "@std/assert"
import { downloadGallery, Result } from "./misc.ts"
import { parsedFetch, parsedImpitFetch } from "./parsedFetch.ts"
import { IGDThreadDetailResponse, InstagramMessage } from "./instagramGQLTypes.ts"
import { fetchInstagramPostMedia } from "./fetchInstagramPostMedia.ts"
import console from "node:console"

function exitError(error: Error | string): never {
  console.error(error)
  Deno.exit(1)
}

async function getBaseRequest(): Promise<Result<Record<string, string>>> {
  const htmlReq = await parsedImpitFetch("https://www.instagram.com/direct/t/", "text")
  if (Error.isError(htmlReq)) return htmlReq
  const html = htmlReq.data

  const av = /"userID":"(\d+)/.exec(html)?.[1]
  if (av === undefined) return new Error("could not find userID in html")
  const fb_dtsg = /"DTSGInitialData",\[\],\{"token":"([^"]+)/.exec(html)?.[1]
  if (fb_dtsg === undefined) return new Error("could not find fb_dtsg in html")
  const lsd = /"LSD",\[\],\{"token":"([^"]+)"/.exec(html)?.[1]
  if (lsd === undefined) return new Error("could not find LSD in html")

  const jazoest = `2${fb_dtsg.split("").reduce((acc, c) => acc + c.charCodeAt(0), 0)}`

  const hardcodedStuff = {
    doc_id: "29373939912287140", // gql query id for IGDThreadDetailQuery
    fb_api_caller_class: "RelayModern",
    fb_api_req_friendly_name: "IGDThreadDetailQuery",
  }

  return { av, fb_dtsg, jazoest, lsd, ...hardcodedStuff }
}

interface ChatContent {
  chatTitle: string
  messages: InstagramMessage[]
}
async function getRecentChatContent(
  chatID: string,
  baseRequest: Record<string, string>,
): Promise<Result<ChatContent>> {
  const formData = new FormData()
  for (const [key, value] of Object.entries(baseRequest))
    formData.append(key, value)
  const variables = JSON.stringify({
    "min_uq_seq_id": null,
    "thread_fbid": chatID,
    "__relay_internal__pv__IGDEnableOffMsysChatThemesQErelayprovider": false,
    "__relay_internal__pv__IGDInitialMessagePageCountrelayprovider": 20,
    "__relay_internal__pv__IGDStoryReplyGroupingEnabledrelayprovider": false,
    "__relay_internal__pv__IGDHideSeenWhenReadReceiptsOffGKrelayprovider": false,
    "__relay_internal__pv__IGDSafetyNoticesWebEnabledrelayprovider": true,
  })
  formData.append("variables", variables)

  const gqlReq = await parsedImpitFetch("https://www.instagram.com/api/graphql", "json", {
    method: "POST",
    body: formData,
  })
  if (Error.isError(gqlReq)) return gqlReq

  const gqlResponse = gqlReq.data as IGDThreadDetailResponse

  const thread = gqlResponse.data.get_slide_thread_nullable.as_ig_direct_thread
  const messages = thread.slide_messages.edges.map((m) => m.node)

  return { chatTitle: thread.thread_title, messages }
}

const CHAT_IDS = Deno.env.get("CHAT_IDS")?.split(",")
assert(
  CHAT_IDS !== undefined && CHAT_IDS.length > 0 && !CHAT_IDS.some((id) => !/^\d+$/.test(id)),
  "CHAT_IDS env var should be a comma seperated list of numbers",
)

const WEBHOOK_URL = Deno.env.get("WEBHOOK_URL")
assert(WEBHOOK_URL !== undefined && URL.canParse(WEBHOOK_URL), "WEBHOOK_URL env var should be a discord webhook url")

console.log(`getting the shit we need to interact with instagram's graphql endpoint`)
const baseRequest = await getBaseRequest()
if (Error.isError(baseRequest)) exitError(baseRequest)

const LAST_CHECKED_MS = await Deno.readTextFile("./LAST_CHECKED_MS").then(Number).catch((_e) => 0)
await Deno.writeTextFile("./LAST_CHECKED_MS", `${Temporal.Now.instant().epochMilliseconds}`)
// get all chat contents concurrently so LAST_CHECKED_MS is more accurate for all of them
console.log("getting recent contents for all chats")
const chats = await Promise.all(CHAT_IDS.map((chatID) => getRecentChatContent(chatID, baseRequest)))

for (const chat of chats) {
  if (Error.isError(chat)) {
    await Deno.writeTextFile("./LAST_CHECKED_MS", `${LAST_CHECKED_MS}`)
    exitError(chat)
  }
}

// no concurrent media downloading because FUCK YOU THIS SHOULD RUN ONCE EVERY 30 MINUTES IT DOESNT NEED TO GO FAST
for (const chat of chats as ChatContent[]) {
  for (const message of chat.messages.toReversed()) {
    // only do messages sent after last run
    if (Number(message.timestamp_ms) < LAST_CHECKED_MS) continue

    const webhookBody = new FormData()
    const payload: Record<string, string> = {
      username: message.sender.name,
      avatar_url: message.sender.user_dict.profile_pic_url,
    }
    let files: Array<File> = []

    switch (message.content.__typename) {
      case "SlideMessageText":
        payload.content = message.content.text_body
        break
      case "SlideMessageImageContent": {
        console.log("downloading image gallery")
        const gallery = await downloadGallery(message.content.attachments.map((a) => a.attachment_cdn_url).filter((s) => typeof s === "string"))
        if (Error.isError(gallery)) {
          payload.content = gallery.message
          break
        }
        files = gallery
        break
      }
      case "SlideMessageXMAContent": {
        console.log("downloading shared post media")
        const gallery = await fetchInstagramPostMedia(message.content.xma.target_url)
        if (Error.isError(gallery)) {
          payload.content = gallery.message
          break
        }
        files = gallery
        break
      }
      default: {
        const prettyContentJson = `\`\`\`json\n${JSON.stringify(message.content, null, 2)}\n\`\`\``
        payload.content = `unhandeled message content type: \`${message.content.__typename}\`\n${prettyContentJson}`
      }
    }

    const fileSize = files.reduce((acc, c) => acc + c.size, 0)
    if (fileSize > 20_000_000 * 0.95) {
      // TODO: bring over transcoder from discord-bot to make it fit
      console.log(`media is too big for discord, skipping upload`)
      payload.content = "files were too big for discord :("
      files = []
    }

    for (let i = 0; i < files.length; i++)
      webhookBody.append(`files[${i}]`, files[i])
    webhookBody.append("payload_json", JSON.stringify(payload))

    // serializing body makes transport with big body more reliable
    const serializedBody = new Response(webhookBody)
    const bodyBytes = await serializedBody.bytes()
    const requestInit = {
      method: "POST",
      headers: {
        "content-type": serializedBody.headers.get("content-type")!,
        "content-length": String(bodyBytes.byteLength),
      },
      body: bodyBytes,
    }

    console.log(`uploading ${message.id}: ${(bodyBytes.byteLength / 1024 / 1024).toFixed(2)} MB`)
    let response
    // but sometimes it still just fails in transport and needs a retry
    for (let attempt = 1; attempt <= 5; attempt++) {
      response = await parsedFetch(WEBHOOK_URL, "bytes", requestInit)

      if (!Error.isError(response)) break
      const retryable = /BadRecordMac|fetch failed|reset|broken pipe|timed out/i.test(response.message)
      if (!retryable || attempt === 5) break
      console.warn(`attempt ${attempt} failed (${response.message}), retrying...`)
      await new Promise((r) => setTimeout(r, 1000 * attempt))
    }
    if (Error.isError(response)) {
      console.error(`failed to send message to webhook: ${response.message}\n`)
      continue
    }
    console.log(`sent\n`)
  }
}
