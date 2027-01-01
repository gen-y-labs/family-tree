import TreeView from "@/components/TreeView";
import { requireRelative } from "@/lib/auth";
import { readTree } from "@/lib/data";

export default async function Home() {
  const { relative } = await requireRelative();
  const { tree, baseSha } = readTree();
  return <TreeView initialTree={tree} initialBaseSha={baseSha} isAdmin={relative.role === "admin"} />;
}
