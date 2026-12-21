export interface SlideMessageTextContent {
  __typename: "SlideMessageText"
  text_body: string
}
export interface SlideMessageImageContent {
  __typename: "SlideMessageImageContent"
  attachments: Array<{ attachment_cdn_url: string | null }>
}
export interface SlideMessageXMAContent {
  __typename: "SlideMessageXMAContent"
  xma: { target_url: string }
}

export type SlideMessageContent =
  | SlideMessageTextContent
  | SlideMessageImageContent
  | SlideMessageXMAContent

export interface InstagramMessage {
  id: string
  content: SlideMessageContent
  timestamp_ms: string
  sender: { name: string; user_dict: { profile_pic_url: string } }
}

export interface IGDirectThread {
  thread_title: string
  slide_messages: { edges: Array<{ node: InstagramMessage }> }
}

export interface IGDThreadDetailResponse {
  data: { get_slide_thread_nullable: { as_ig_direct_thread: IGDirectThread } }
}
