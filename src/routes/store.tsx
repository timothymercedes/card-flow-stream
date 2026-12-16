import { createFileRoute } from "@tanstack/react-router";
import { SellerHub } from "@/components/SellerHub";
export const Route = createFileRoute("/store")({
  head:()=>({meta:[{title:'Seller Hub — PullBid Live'},{name:'description',content:'Manage your PullBid Live Marketplace store and public store sharing.'},{property:'og:title',content:'Seller Hub — PullBid Live'},{property:'og:description',content:'Manage your Marketplace store and public store link.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),
  component: SellerHub
});
