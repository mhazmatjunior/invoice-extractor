import { processDocument } from "@/lib/extract";
import { countUpload } from "@/lib/limits";
import { MAX_BYTES } from "@/lib/read-document";
import { UserError } from "@/lib/user-error";

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    if (Number(request.headers.get("content-length")) > MAX_BYTES + 10_000) {
      throw new UserError("The file is over 4 MB.", 413);
    }
    const file = (await request.formData().catch(() => null))?.get("file");
    if (!(file instanceof File)) throw new UserError("Choose a file to upload.");
    if (file.size > MAX_BYTES) throw new UserError("The file is over 4 MB.", 413);

    // Vercel sets x-real-ip itself, so a visitor can't fake it.
    await countUpload(request.headers.get("x-real-ip") ?? "unknown");
    return Response.json(await processDocument(new Uint8Array(await file.arrayBuffer())));
  } catch (error) {
    if (error instanceof UserError) return Response.json({ error: error.message }, { status: error.status });
    console.error(error);
    return Response.json({ error: "Something went wrong while reading this file." }, { status: 500 });
  }
}
