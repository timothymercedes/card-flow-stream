import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/uploadTasks", () => ({ managedStorageUpload: vi.fn() }));
import { embeddedPhotoBlob, isEmbeddedPhoto, linkPhotos } from "./vaultPhoto";

const PIC = "data:image/jpeg;base64," + btoa("front-picture");
const BACK = "data:image/jpeg;base64," + btoa("back-picture");
const LINK = "https://files.test/storage/v1/object/public/vault-images/u1/a.jpg";

describe("Vault photos are stored as files, never inside the record", () => {
  it("replaces every embedded photo with the link of its stored file", async () => {
    let n = 0;
    const out = await linkPhotos({ front: PIC, back: BACK }, async () => `https://files.test/p${++n}.jpg`);
    expect(out).toEqual({ front: "https://files.test/p1.jpg", back: "https://files.test/p2.jpg" });
    expect(Object.values(out).some(isEmbeddedPhoto)).toBe(false);
  });
  it("stores the same picture once when it is used in several places", async () => {
    const upload = vi.fn(async () => LINK);
    const out = await linkPhotos({ front: PIC, original: PIC, back: null }, upload);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(out).toEqual({ front: LINK, original: LINK, back: null });
  });
  it("leaves links and empty places alone without uploading", async () => {
    const upload = vi.fn(async () => LINK);
    expect(await linkPhotos({ front: LINK, back: "", original: undefined }, upload)).toEqual({ front: LINK, back: null, original: null });
    expect(upload).not.toHaveBeenCalled();
  });
  it("stops the save when the upload fails or hands back an embedded photo", async () => {
    await expect(linkPhotos({ front: PIC }, async () => { throw new Error("offline"); })).rejects.toThrow("offline");
    await expect(linkPhotos({ front: PIC }, async () => PIC)).rejects.toThrow();
    await expect(linkPhotos({ front: "data:text/html;base64,AAAA" }, async () => LINK)).rejects.toThrow();
  });
  it("reads the picture bytes out of an embedded photo", async () => {
    const blob = embeddedPhotoBlob(PIC)!;
    expect(blob.type).toBe("image/jpeg");
    expect(await blob.text()).toBe("front-picture");
    expect(embeddedPhotoBlob("data:image/jpeg;base64,")).toBeNull();
  });
});
