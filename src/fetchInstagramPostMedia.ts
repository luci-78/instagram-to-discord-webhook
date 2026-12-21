import { downloadGallery, downloadMedia, Result } from "./misc.ts"
import { parsedImpitFetch } from "./parsedFetch.ts"

export async function fetchInstagramPostMedia(url: string): Promise<Result<File[]>> {
  const postResp = await parsedImpitFetch(url, "text")
  if (Error.isError(postResp))
    return new Error(`failed to get post page: \`${postResp.message}\``)

  const caroselMedia = /"carousel_media":(\[\{.*?\}\]),/.exec(postResp.data)?.[1]
  if (caroselMedia !== undefined) {
    const urls = caroselMedia.matchAll(/"image_versions2":\{"candidates":\[\{"url":("[^"]*")/gi)
      .map((matchArray) => JSON.parse(matchArray[1]!) as string)
      .toArray()
    if (urls.length !== 0)
      return downloadGallery(urls)
  }

  const videoUrl: string | null = JSON.parse(/"video_versions":\[\{"type":\d+,"url":("[^"]*")/.exec(postResp.data)?.[1] ?? "null")
  if (videoUrl !== null) {
    const video = await downloadMedia(videoUrl)
    if (Error.isError(video))
      return new Error("failed to download video")
    return [video]
  }

  const imageUrl: string | null = JSON.parse(/"image_versions2":\{"candidates":\[\{"url":("[^"]*")/.exec(postResp.data)?.[1] ?? "null")
  if (imageUrl !== null) {
    const image = await downloadMedia(imageUrl)
    if (Error.isError(image))
      return new Error("failed to download image")
    return [image]
  }

  return new Error("no image carousel, video, or image found on that post")
}
