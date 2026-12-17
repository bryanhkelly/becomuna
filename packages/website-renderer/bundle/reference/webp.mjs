/** Accept only a bounded, single-chunk lossy WebP (VP8 key frame).
 * No animation, alpha, metadata, extension chunks or trailing bytes.
 * Container inspection is not a full codec decoder.
 */
export function inspectWebp(bytes) {
  const fail=()=>{throw new Error('Invalid or non-normalized WebP');};
  const four=(i,s)=>[...s].every((c,j)=>bytes[i+j]===c.charCodeAt(0));
  const u32=i=>bytes[i]+256*bytes[i+1]+65536*bytes[i+2]+16777216*bytes[i+3];
  if(bytes.length<30||!four(0,'RIFF')||!four(8,'WEBP')||!four(12,'VP8 ')||u32(4)+8!==bytes.length)fail();
  const length=u32(16);
  if(length<10||20+length+(length%2)!==bytes.length||(length%2&&bytes[bytes.length-1]!==0))fail();
  const frameTag=bytes[20]+256*bytes[21]+65536*bytes[22];
  if((frameTag&1)!==0||!(frameTag&16)||((frameTag>>1)&7)>3||(frameTag>>5)>length-10||bytes[23]!==157||bytes[24]!==1||bytes[25]!==42)fail();
  const width=(bytes[26]+256*bytes[27])&16383,height=(bytes[28]+256*bytes[29])&16383;
  if(!width||!height||width>4096||height>4096)fail();
  return {width,height};
}
