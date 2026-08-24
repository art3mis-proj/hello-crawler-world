import { createHash } from "node:crypto";
import { createReadStream, statSync } from "node:fs";
import { resolve } from "node:path";

import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { Upload } from "tus-js-client";

const BUCKET = "sticker-downloads";
const OBJECT = "777004b14638342a905fb74dd91dc9b4e2ad08e61280c4037a32110d0d016fdd.pdf";
const EXPECTED_SHA256 = "777004b14638342a905fb74dd91dc9b4e2ad08e61280c4037a32110d0d016fdd";
const DEFAULT_SOURCE = "docs/private/assets/stickers/hello-crawler-stickers.pdf";
const CHUNK_SIZE = 6 * 1024 * 1024;
const { loadEnvConfig } = nextEnv;

loadEnvConfig(process.cwd());

const sourcePath = resolve(process.argv[2] ?? DEFAULT_SOURCE);
const supabaseUrl = process.env.SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

if (!supabaseUrl || !secretKey) {
  throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY are required.");
}

const sourceStats = statSync(sourcePath);
const digest = createHash("sha256");

await new Promise((resolveDigest, rejectDigest) => {
  const stream = createReadStream(sourcePath);
  stream.on("data", (chunk) => digest.update(chunk));
  stream.on("error", rejectDigest);
  stream.on("end", resolveDigest);
});

const actualSha256 = digest.digest("hex");
if (actualSha256 !== EXPECTED_SHA256) {
  throw new Error(
    `Refusing to upload an unverified PDF. Expected ${EXPECTED_SHA256}, received ${actualSha256}.`,
  );
}

const projectUrl = new URL(supabaseUrl);
const projectRef = projectUrl.hostname.split(".", 1)[0];
if (!projectRef) throw new Error("SUPABASE_URL does not contain a project reference.");

const endpoint = `https://${projectRef}.storage.supabase.co/storage/v1/upload/resumable`;

await new Promise((resolveUpload, rejectUpload) => {
  const upload = new Upload(createReadStream(sourcePath), {
    endpoint,
    headers: {
      apikey: secretKey,
      authorization: `Bearer ${secretKey}`,
      "x-upsert": "true",
    },
    metadata: {
      bucketName: BUCKET,
      objectName: OBJECT,
      contentType: "application/pdf",
      cacheControl: "0",
    },
    chunkSize: CHUNK_SIZE,
    retryDelays: [0, 3_000, 5_000, 10_000, 20_000],
    uploadDataDuringCreation: true,
    removeFingerprintOnSuccess: true,
    onError: rejectUpload,
    onSuccess: resolveUpload,
  });

  upload.start();
});

const supabase = createClient(supabaseUrl, secretKey, {
  auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
});
const { data: uploadedObject, error: inspectionError } = await supabase.storage
  .from(BUCKET)
  .info(OBJECT);

if (inspectionError || uploadedObject.size !== sourceStats.size) {
  throw new Error(
    inspectionError?.message ??
      `Uploaded object size mismatch: expected ${sourceStats.size}, received ${uploadedObject.size}.`,
  );
}

console.log(
  `Verified private sticker upload: ${BUCKET}/${OBJECT} (${sourceStats.size} bytes, sha256 ${actualSha256}).`,
);
