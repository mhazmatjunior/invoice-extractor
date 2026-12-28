import { readFile } from "node:fs/promises";
import path from "node:path";
import { uploadsEnabled } from "@/lib/limits";
import { SAMPLES } from "@/lib/samples";
import type { ProcessedDocument } from "@/lib/schema";
import { Workspace, type SampleLink } from "./workspace";

export const dynamic = "force-dynamic";

async function recorded(id: string): Promise<ProcessedDocument | null> {
  try {
    return JSON.parse(await readFile(path.join(process.cwd(), "data/recorded", `${id}.json`), "utf8"));
  } catch {
    return null; // "npm run evaluate" has not been run yet
  }
}

export default async function Home() {
  const samples: SampleLink[] = await Promise.all(
    SAMPLES.map(async ({ id, title, note, file }) => ({ id, title, note, file, recorded: await recorded(id) })),
  );
  return <Workspace samples={samples} canUpload={uploadsEnabled()} />;
}
