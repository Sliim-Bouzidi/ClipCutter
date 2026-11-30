import { loader } from "fumadocs-core/source";
import { docs } from "@/.source/server";

export const source = loader({ baseUrl: "/docs", source: docs.toFumadocsSource() });

export type DocLink = { title: string; url: string };

/** The docs pages in sidebar order (content/docs/meta.json). */
export function docLinks(): DocLink[] {
  return source.getPageTree().children.flatMap((node) =>
    node.type === "page" ? [{ title: String(node.name), url: node.url }] : []);
}
