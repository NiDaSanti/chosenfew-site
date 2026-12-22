# Gallery

The gallery at `/gallery` is built from `data/gallery.json`. Adding a photo needs no code changes.

## Add a photo

1. Prepare the image: resize so the longest side is about 2000 px and save it as `.webp`
   (or `.jpg`). Remove location data from phone photos before publishing.
2. Put it in `public/img/gallery/`.
3. Add an entry to `data/gallery.json`:

```json
{
	"src": "/img/gallery/giveaway-march-2027.webp",
	"alt": "Volunteers handing out grocery bags at the March giveaway",
	"caption": "March Giveaway",
	"category": "Community Impact Events",
	"width": 2000,
	"height": 1333
}
```

4. Make the smaller copies that keep the site fast:

   ```sh
   python3 scripts/optimize-images.py
   ```

   This writes `photo-320.webp`, `photo-640.webp` and so on next to each photo
   the site uses, and updates `data/image-variants.json`. Phones and
   thumbnails then download a small copy instead of the full photo. Commit the
   new files along with the photo. (Needs Pillow: `pip3 install Pillow`.
   Skipping this step still works; the photo just loads at full size.)
5. Restart the server (data files are read once at startup).

## Fields

| Field | Required | Notes |
|---|---|---|
| `src` | yes | Full-size image, shown in the viewer. |
| `alt` | yes | Describes the photo for screen readers. Say what is happening, not "photo of". |
| `caption` | no | Short title under the thumbnail and in the viewer. |
| `category` | no | Free text. Filter buttons appear once two or more categories are used. Photos with the same category text are grouped. |
| `width`, `height` | no | Pixel size. Prevents the page from jumping while images load. |
| `thumb` | no | Smaller version for the grid (about 600 px). Falls back to `src`. |

Photos appear in the order they are listed. Put the strongest first: the first page shows 24.

## Before publishing a photo

- Get consent from the people in it. Take extra care with minors, residents of the halfway houses
  and anyone in reentry programs.
- Avoid house numbers, street signs or anything that reveals a housing location.

## Show a photo on a ministry page or the Give page

Photos must be in `data/gallery.json` first.

- **Ministry page:** list up to four gallery `src` values under `"photos"` for that
  ministry in `data/ministries.json`. They appear in an "In pictures" strip, and
  "See all photos" opens the gallery filtered to the first photo's category.
- **Give page:** edit the `GIVE_PHOTOS` list near the top of `routes/pages.js`.

Restart the server after editing data files.
