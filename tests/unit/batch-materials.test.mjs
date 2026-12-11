// Batch learning materials: input validation, module grouping and signed file URLs.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = "demo-cloud";
process.env.CLOUDINARY_API_KEY = "key";
process.env.CLOUDINARY_API_SECRET = "secret";

const { parseMaterialInput, parseExternalUrl, groupByModule, DEFAULT_MODULE } = await import("@/lib/lms/materials");
const { signedDeliveryUrl, batchMaterialFolder } = await import("@/lib/media/cloudinary");

const base = { title: "Varnam practice", description: "  Slow tempo first ", module: "", lessonNumber: "3", status: "published" };

describe("parseMaterialInput", () => {
  test("YouTube: stores only the validated video id", () => {
    const r = parseMaterialInput("youtube", { ...base, url: "https://youtu.be/dQw4w9WgXcQ?si=x" });
    assert.deepEqual(r.errors, {});
    assert.equal(r.videoId, "dQw4w9WgXcQ");
    assert.equal(r.url, null);
    assert.deepEqual(r.value, { title: "Varnam practice", description: "Slow tempo first", module: DEFAULT_MODULE, lessonNumber: 3, status: "published" });
  });

  test("rejects a non-YouTube video link, a missing title and a bad lesson number", () => {
    const r = parseMaterialInput("youtube", { ...base, title: " ", lessonNumber: "0", url: "https://vimeo.com/123456" });
    assert.ok(r.errors.url && r.errors.title && r.errors.lessonNumber);
  });

  test("external links must be https without credentials", () => {
    assert.equal(parseExternalUrl("https://example.com/raga"), "https://example.com/raga");
    for (const bad of ["http://example.com", "javascript:alert(1)", "https://u:p@example.com", "", null]) assert.equal(parseExternalUrl(bad), null);
    assert.ok(parseMaterialInput("link", { ...base, url: "ftp://x" }).errors.url);
  });

  test("anything but 'published' saves as a draft; file types need no URL", () => {
    const r = parseMaterialInput("pdf", { ...base, status: "anything", lessonNumber: "" });
    assert.deepEqual(r.errors, {});
    assert.equal(r.value.status, "draft");
    assert.equal(r.value.lessonNumber, null);
  });
});

test("groupByModule keeps first-appearance module order and item order", () => {
  const groups = groupByModule([
    { id: "c", module: "Basics", order: 3 },
    { id: "a", module: "Basics", order: 1 },
    { id: "b", module: "Varnams", order: 2 },
  ]);
  assert.deepEqual(groups.map((g) => [g.module, g.items.map((i) => i.id)]), [["Basics", ["a", "c"]], ["Varnams", ["b"]]]);
});

describe("Cloudinary authenticated delivery", () => {
  test("signed URLs use the authenticated type and an 8-character signature", () => {
    const asset = { publicId: "swaranjanam/batches/b1/materials/x", resourceType: "image", format: "pdf", version: 12 };
    const url = signedDeliveryUrl(asset);
    assert.match(url, /^https:\/\/res\.cloudinary\.com\/demo-cloud\/image\/authenticated\/s--[A-Za-z0-9_-]{8}--\/v12\/swaranjanam\/batches\/b1\/materials\/x\.pdf$/);
    const download = signedDeliveryUrl(asset, { attachment: true });
    assert.match(download, /\/authenticated\/s--[A-Za-z0-9_-]{8}--\/fl_attachment\/v12\//);
    assert.notEqual(url.split("/")[6], download.split("/")[6], "the transformation is part of the signature");
  });

  test("batch folders reject unsafe ids", () => {
    assert.equal(batchMaterialFolder("abc_123"), "swaranjanam/batches/abc_123/materials/");
    assert.throws(() => batchMaterialFolder("../x"));
  });
});
