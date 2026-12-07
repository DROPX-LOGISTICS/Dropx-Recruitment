import type { CreativePreview } from "@/lib/meta-media-upload";

export default function MetaPosterGuidance({ media }: { media?: Pick<CreativePreview, "width" | "height" | "kind"> | null }) {
  return <div className="meta-poster-guidance" role="note" aria-label="Poster size and placement guidance">
    <div className="meta-poster-guidance-heading">
      <span className="meta-poster-guidance-icon" aria-hidden="true">i</span>
      <strong>Recommended poster: 9:16 vertical</strong>
      <span className="meta-poster-guidance-size">1080 × 1920 px</span>
    </div>
    <span>Keep phone numbers, location and key text in the centre 1080 × 1080 area. Leave the top, bottom and edges clear of essential text to reduce overlap with Apply now and other Meta controls.</span>
    <span>Placement crops vary. Check every placement preview before publishing.</span>
    {media ? <span>Selected {media.kind === "video" ? "video" : "image"}: <b>{media.width} × {media.height} px</b>{media.width === media.height ? " · 1:1 square" : Math.abs(media.width / media.height - 9 / 16) < 0.01 ? " · 9:16 portrait" : ""}</span> : null}
  </div>;
}
