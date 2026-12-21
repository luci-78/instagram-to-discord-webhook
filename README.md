# Instagram to Discord Webhook
Scrapes things people have sent to you on instagram, downloads the media, and sends it to you through a webhook

Quickly hacked together using code from [my bot](https://rentry.co/luci-bot)

## Setup:
Create `.env` (`cp .env.example .env`) and fill in relevant values:
- `WEBHOOK_URL`: create a channel webhook
  - ex: `https://discord.com/api/webhooks/.../...`
- `CHAT_IDS`: comma seperated list of chat ids to scrape recent messages from
  - ex: `824116656280140,751388878057603,509035208699537`
  - (get these from the url of the chat: instagram.com/direct/t/**THIS_NUMBER**)

Create `cookies.txt`
1. open an incognito browser with https://addons.mozilla.org/en-US/firefox/addon/cookies-txt/
2. sign into instagram
3. save site cookies
