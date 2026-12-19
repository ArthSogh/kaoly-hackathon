// HTTP face of the knowledge-graph tools. Example: /api/kg/resolve?q=arnaud
import type { NextRequest } from "next/server";
import { egoMap, getNode, neighbors, resolve, searchMessages, timeline, weekMap } from "@/lib/kg";

export async function GET(request: NextRequest, { params }: { params: Promise<{ tool: string }> }) {
  const { tool } = await params;
  const p = request.nextUrl.searchParams;
  const q = p.get("q") ?? "";
  const id = p.get("id") ?? "";
  try {
    switch (tool) {
      case "resolve":
        return Response.json(resolve(q, p.get("type") ?? undefined));
      case "get":
        return Response.json(getNode(id));
      case "neighbors":
        return Response.json(neighbors(id, Number(p.get("perType") ?? 8)));
      case "timeline":
        return Response.json(timeline(id, p.get("from") ?? "", p.get("to") ?? "9999"));
      case "map":
        return Response.json(id ? egoMap(id) : weekMap());
      case "search":
        return Response.json(searchMessages(q, p.get("entity") ?? undefined));
      default:
        return Response.json({ error: `unknown tool: ${tool}` }, { status: 404 });
    }
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
}
