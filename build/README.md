# Icons (clean bold X)

Source: `icon.svg`

For Windows taskbar + installer:

```bash
# ImageMagick
magick -background none icon.svg -resize 256x256 icon.png
magick icon.png -define icon:auto-resize=256,128,64,48,32,16 icon.ico
```

Put `icon.ico` here for Windows, `icon.png` (512px) for Mac/Linux.

electron-builder reads:
- build/icon.ico (Windows)
- build/icon.png (Mac/Linux)
