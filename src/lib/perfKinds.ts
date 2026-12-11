// What each performance figure measures, in plain words (pure, client-safe). Taken from where each figure is recorded.
export const PERF_KIND_MEANING: Record<string, { name: string; meaning: string }> = {
  client_nav: { name: "First page load", meaning: "The full first load of a page in the browser, from the address being opened until everything on it has finished loading. Moving between pages inside the app afterwards is measured separately as “Moving between pages”." },
  route_change: { name: "Moving between pages", meaning: "Moving from one page to another inside the app, from the tap until the new page is drawn. This is what members feel most of the time; the target is under one second." },
  msg_delivery: { name: "Message delivery", meaning: "A private message, from tapping Send until the live update carrying it comes back to the sender's device — the same path that delivers it to the other person. The target is under half a second." },
  ws: { name: "Live-update connection", meaning: "How long a live-update channel takes to connect when a page opens it (measured once per connection). It is not the time a chat message or bid takes to arrive; that is measured separately as “Message delivery”." },
  server_fn: { name: "App requests", meaning: "Requests the app sends to the server, such as loading or saving." },
  server_route: { name: "Server addresses", meaning: "Requests from outside services and scheduled jobs." },
  db_query: { name: "Database reads and writes", meaning: "Individual database requests." },
  external_api: { name: "Outside services", meaning: "Calls to services such as carriers or card processing." },
  bid: { name: "Bids", meaning: "Placing a bid, from the tap to the confirmed result." },
  chat: { name: "Chat messages", meaning: "Sending a chat message, from the tap to the confirmed result." },
  upload: { name: "Uploads", meaning: "Sending a file." },
  image_upload: { name: "Picture uploads", meaning: "Sending a picture." },
  stripe: { name: "Payments", meaning: "Payment steps with the card processor." },
  shipping: { name: "Shipping", meaning: "Shipping rates and labels." },
  live_view: { name: "Live show playback", meaning: "Starting to watch a live show." },
};
export const perfKindName = (kind: string) => PERF_KIND_MEANING[kind]?.name ?? kind;
