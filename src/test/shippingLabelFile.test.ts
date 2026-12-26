import { describe, expect, it } from "vitest";
import { labelFileKind, labelFileName, labelSourceUrl } from "@/lib/shippingLabelFile";

describe("the original label is only fetched from a carrier label store", () => {
  it("accepts the EasyPost label store", () => {
    expect(labelSourceUrl("https://easypost-files.s3.us-west-2.amazonaws.com/files/postage_label/20261225/e8c954.pdf")?.hostname).toBe("easypost-files.s3.us-west-2.amazonaws.com");
    expect(labelSourceUrl("https://easypost-files.s3-us-west-2.amazonaws.com/files/postage_label/x.png")).not.toBeNull();
  });
  it("refuses any other address, plain http and look-alike hosts", () => {
    expect(labelSourceUrl("http://easypost-files.s3.us-west-2.amazonaws.com/x.pdf")).toBeNull();
    expect(labelSourceUrl("https://easypost-files.s3.us-west-2.amazonaws.com.evil.example/x.pdf")).toBeNull();
    expect(labelSourceUrl("https://other-bucket.s3.us-west-2.amazonaws.com/x.pdf")).toBeNull();
    expect(labelSourceUrl("https://169.254.169.254/latest/meta-data")).toBeNull();
    expect(labelSourceUrl("https://user:pw@easypost-files.s3.us-west-2.amazonaws.com/x.pdf")).toBeNull();
    expect(labelSourceUrl("not a url")).toBeNull();
    expect(labelSourceUrl(null)).toBeNull();
  });
});

describe("only a real label file is passed on", () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  it("recognises PDF and PNG by their first bytes", () => {
    expect(labelFileKind(bytes("%PDF-1.4 ..."))).toEqual({ type: "application/pdf", ext: "pdf" });
    expect(labelFileKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toEqual({ type: "image/png", ext: "png" });
  });
  it("refuses a web page or an empty answer", () => {
    expect(labelFileKind(bytes("<html><script>"))).toBeNull();
    expect(labelFileKind(new Uint8Array())).toBeNull();
  });
  it("names the saved file after the order", () => {
    expect(labelFileName("PB-001083", "0f8fad5b-d9cb-469f-a165-70867728950e", "pdf")).toBe("PullBidLive-label-PB-001083.pdf");
    expect(labelFileName('a"/../b', "0f8fad5b-d9cb-469f-a165-70867728950e", "pdf")).toBe("PullBidLive-label-ab.pdf");
    expect(labelFileName(null, "0f8fad5b-d9cb-469f-a165-70867728950e", "png")).toBe("PullBidLive-label-0f8fad5b.png");
  });
});
