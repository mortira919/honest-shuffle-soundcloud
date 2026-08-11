# Honest Shuffle for SoundCloud

Chrome MV3 extension: true Fisher–Yates shuffle for likes/playlists, full queue, related/radio, EQ, personal list, downloads.

## Install

1. Clone this repo  
2. `chrome://extensions` → Developer mode → **Load unpacked** → this folder  
3. Open [soundcloud.com/you/likes](https://soundcloud.com/you/likes) while logged in  
4. Orange **HS** button (bottom-right)

## Features

- **Honest shuffle** — full list via api-v2 + Fisher–Yates queue  
- **Queue UI** — full order, click to jump  
- **Related / Radio** — similar tracks from all of SoundCloud  
- **EQ + volume normalizer** (HTML5 stream path)  
- **My list** — save tracks locally, shuffle later  
- **Download** current track (when progressive/stream available)  
- Export txt / json / yt-dlp  
- Filters, hotkeys, hide Go+ banners  

## Hotkeys (on soundcloud.com)

| Key | Action |
|-----|--------|
| `Shift+S` | Shuffle |
| `Shift+D` | Download current |
| `Shift+L` | Copy track link |
| `Shift+R` | Radio from current |

## Notes

- Uses SoundCloud public **api-v2** + page `client_id`. Stay logged in for `/you/likes`.  
- Respect artists and [SoundCloud Terms](https://soundcloud.com/terms-of-use). Download only content you’re allowed to keep.  
- EQ needs the **stream** player path; turn EQ off if audio goes silent.

## License

MIT
