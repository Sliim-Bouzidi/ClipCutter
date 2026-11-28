// The build this server runs. Open pages compare it with the build they were loaded from.
export function GET() {
  return Response.json(
    { build: process.env.NEXT_PUBLIC_BUILD_ID || "dev" },
    { headers: { "cache-control": "no-store" } },
  );
}
