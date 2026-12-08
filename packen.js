const AB = 400000;

const durch = (inhalt, filter) => new Response(new Blob([inhalt]).stream().pipeThrough(filter));

export async function packe(text) {
  if (text.length < AB) return text;
  const bytes = new Uint8Array(await durch(text, new CompressionStream("gzip")).arrayBuffer());
  const happen = [];
  for (let i = 0; i < bytes.length; i += 32768) happen.push(String.fromCharCode(...bytes.subarray(i, i + 32768)));
  return "gz:" + btoa(happen.join(""));
}

export async function entpacke(text) {
  if (!text.startsWith("gz:")) return text;
  return durch(Uint8Array.from(atob(text.slice(3)), z => z.charCodeAt(0)), new DecompressionStream("gzip")).text();
}
