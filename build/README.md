# App icons

- `icon.svg` — source logo
- For Windows builds, add `icon.ico` (256x256+)
- For Mac/Linux, add `icon.png` (512x512 or 1024x1024)

Convert quickly:

```bash
# with ImageMagick
magick convert -background none icon.svg -resize 512x512 icon.png
magick convert icon.png -define icon:auto-resize=256,128,64,48,32,16 icon.ico
```

Or use https://convertio.co/svg-ico/
