import { type ImgHTMLAttributes } from "react";
import { ProtectedImage } from "@/components/ProtectedMedia";
import { mediaReference } from "@/lib/securityMediaPolicy";

/** No URL passthrough or signing cache: permissions are checked for every read. */
export function BazaarImage({ src, ...rest }: Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & { src: string }) {
  return <ProtectedImage src={mediaReference("bazaar", src)} {...rest} />;
}
