// Local/dev proxy: forwards /api/* to the FastAPI service at request time.
// In production Caddy routes /api/* straight to the API and this handler is unused.
import type { NextRequest } from "next/server";

const API = process.env.API_INTERNAL_URL || "http://localhost:8000";
const PASS_REQ = ["content-type", "x-forwarded-for", "cf-connecting-ip", "range"];
const PASS_RES = ["content-type", "content-length", "content-disposition", "retry-after", "cache-control",
  "accept-ranges", "content-range", "last-modified", "etag"];

async function proxy(req: NextRequest, ctx: RouteContext<"/api/[...path]">) {
  const { path } = await ctx.params;
  const target = `${API}/api/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;
  const headers = new Headers();
  for (const h of PASS_REQ) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  // So the API can build absolute links (the MCP endpoint returns download URLs).
  headers.set("x-forwarded-host", req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host);
  headers.set("x-forwarded-proto", req.nextUrl.protocol.replace(":", ""));
  const init: RequestInit = { method: req.method, headers, cache: "no-store", redirect: "manual" };
  if (req.method !== "GET" && req.method !== "HEAD") init.body = await req.text();
  let upstream: Response;
  try {
    upstream = await fetch(target, init);
  } catch {
    return Response.json({ detail: "The service is starting or unavailable. Try again shortly." }, { status: 502 });
  }
  const out = new Headers();
  for (const h of PASS_RES) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export const GET = proxy;
export const POST = proxy;
export const HEAD = proxy;
