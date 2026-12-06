export interface VerifiedArtifact {
  contentBase64: string;
  contentType: string;
  filename: string;
  sha256: string;
}

export async function verifiedArtifactBytes(artifact: VerifiedArtifact) {
  const bytes = Uint8Array.from(atob(artifact.contentBase64), (char) =>
    char.charCodeAt(0),
  );
  const checksum = Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
  )
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  if (checksum !== artifact.sha256)
    throw new Error('Artifact integrity check failed.');
  return bytes;
}

export async function downloadVerifiedArtifact(
  artifact: VerifiedArtifact,
  stillCurrent: () => boolean,
) {
  const bytes = await verifiedArtifactBytes(artifact);
  if (!stillCurrent()) return;
  const url = URL.createObjectURL(
    new Blob([bytes], { type: artifact.contentType }),
  );
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = artifact.filename;
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
