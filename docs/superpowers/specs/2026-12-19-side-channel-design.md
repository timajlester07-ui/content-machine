# Side channel: a faceless YouTube channel Jarvis mostly runs

Status: design approved in chat (2026-12-19). Build after the owner's weekly usage resets.

## Why

The owner wants extra income on the side without filming more. His own TikTok stays his main thing and he
keeps posting it himself. The side channel is a second, mostly faceless YouTube channel in a
self-improvement niche for guys 18 to 25: lifting, fits (fashion) and money. It is linked to him: videos
and descriptions can point to his Playbook, his coaching and his sponsor code.

Success: a steady 3 Shorts a week plus one long video every week or two, each needing only a few minutes of
his time (reading the script out loud), at $0 in tools.

## Goals

- Scout and Writer cover the side niche alongside TikTok; side scripts are their own queue.
- He records the voiceover on his phone, right on the script card in Jarvis (the script shows as a
  teleprompter). Uploading an existing voice memo works too.
- Jarvis builds the video by itself: captions timed to his words, his own clips and photos, simple text and
  number cards, and music, then saves the finished file to the "Jarvis Media/Finished/Side channel" folder
  in his Google Drive.
- Each finished video waits on a Side channel desk with its title, description and tags to copy. He uploads
  it to YouTube himself and ticks it as posted.

## Non-goals

- No automatic posting, no YouTube API, no logins to YouTube. Nothing posts without his tap.
- No AI voice in v1 (free ones hurt retention; good ones cost money). His voice only.
- No analytics in v1.

## Anti-goals (a failure even if it works)

- Templated slop: the same video with words swapped. YouTube's "inauthentic content" rule demonetizes it.
  Every script has a real point and a real example.
- Someone else's footage or music: no movie, show or anime clips, no reposted podcast clips, no music from
  outside YouTube's Audio Library. (The TikTok "clips under 8K" rule does not apply here: YouTube's Content
  ID claims them.)
- His face in most videos. Faceless for the most part (see rules).
- His private money numbers on a public channel. Scripts never use Wallet balances or amounts; examples
  are made up or in [brackets] for him to fill in.

## Content rules

- Everything Reviewer already blocks on TikTok scripts (lift numbers above his real ones, follower or view
  claims, "guaranteed" results, medical claims, the voice guide's never list, brand mentions without #ad).
- Money scripts: no stock or crypto picks, no get-rich-quick promises, and the line "Not financial advice"
  in the description.
- Sponsor: a spoken or on-screen sponsor mention follows the TikTok #ad rules, and the notes remind him to
  tick YouTube's "paid promotion" box. In descriptions, the sponsor link always carries its disclosure line.
- Faceless: a clip where his face is visible is used only when the script's shot line says "face ok", and at
  most once per video.
- Not made for kids.

## Formats

- Short: vertical 1080x1920, 30 to 58 seconds, word-by-word captions, a cut or card change every 1 to 3
  seconds.
- Long: horizontal 1920x1080, 8 to 10 minutes, chapter cards, the same caption style smaller.

## Approaches considered

1. **The Mac does the media work (chosen).** Google Drive for desktop syncs "Jarvis Media" to the Mac. A small
   local job renders there with ffmpeg and writes into the synced Finished folder. Video files never pass
   through chat tools, it costs nothing, and the Mac's CPU handles a Short in minutes. Cost: videos only
   build while the Mac is awake (the desk says "waiting for your Mac").
2. Render in a cloud Claude session through the Drive connector. Rejected: clips are too large to move
   through the connector, and every video would spend the owner's usage.
3. Render on the Railway server. Rejected: it raises the hosting bill, needs a speech model on the server,
   and the volume is too small for his clips.

## How it works (decided)

- **Record:** `store.side` (server-owned, changed by POST ops like the food log) holds side scripts, their
  status (`script → voice → building → ready → posted`, plus `stuck`), voice files (saved on the volume
  like meal photos, audio only, up to 12 minutes, kept 30 days after posting) and the clip index.
- **Writing:** the content loop writes side scripts into open side days (3 Shorts a week, a long one every
  other week) through a new job-token route. Each script has: title, format, the spoken script, a shot
  line per beat (a tag such as "deadlift lockout", "fit check streetwear", "money card: 50/30/20", or
  "photo: sneakers"), YouTube title, description and up to 15 tags. The server runs Reviewer's checks plus
  the side rules above; a failed script goes back to the loop the same way TikTok scripts do.
- **Clip library:** the Mac job makes a small contact sheet for each new file in "Raw clips" and "Photos"
  and posts it to Jarvis. The loop looks at each sheet and saves tags: up to 8 words, `face: yes/no`, and
  which topics it suits (lifting, fits, money, lifestyle). Same pattern as meal photos.
- **Building:** once a script has a voice, the Mac job (launchd, every 10 minutes, and on wake) downloads the
  voice, gets word timings with a local Whisper model (no Python on the Mac; a Node binding or a compiled
  binary), lines the shot lines up with the words, picks the best-tagged clip for each beat (no reuse within
  a video, faceless rule applied), falls back to his photos with a slow zoom, then to a text or number card,
  adds captions and an Audio Library track under the voice, renders, saves to Drive, and marks the script
  ready with the file name. A failure marks it `stuck` with the reason.
- **Desk:** a "Side channel" desk in the Social office shows the queue by status, the record button and
  teleprompter, and for ready videos the copy buttons and a Posted tick.
- **Auth:** the Mac job uses the job token, kept in a file only the owner's user can read, outside the
  project folder and never in the repo.

## Left to the builder

- Exact route names, ops and the record's field names.
- Caption look (one free open-licence font, his brand colours) and card designs.
- How shot lines match tags (simple word overlap is fine to start).
- Which Whisper build runs best on his Intel Mac.
- Free stock footage (Pexels) as an extra fallback, only if he adds a free key on the Mac. Optional, not v1.

## Owner's to-dos

- Create the YouTube channel (a name and look that fit the niche; Claude can design the avatar and banner).
- Install Google Drive for desktop on the Mac.
- Download 5 to 10 tracks he likes from YouTube's Audio Library into "Jarvis Media/Side channel/Music".
