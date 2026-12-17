/** Bounded metadata-free baseline/progressive JPEG container inspection.
 * This validates framing and dimensions, not entropy decoding or image rights.
 * Only normalized JFIF RGB/grayscale images may enter the local asset library.
 */
export function inspectJpeg(bytes) {
  const fail = () => { throw new Error('Invalid or non-normalized JPEG'); };
  const size=bytes.length;
  const u16=i=>(bytes[i]<<8)|bytes[i+1];
  if(size<16 || bytes[0]!==255 || bytes[1]!==216) fail();
  let pos=2,frame=null,scans=0,inScan=false,jfif=false,segments=0;
  while(pos<size) {
    if(inScan) {
      while(pos<size && bytes[pos]!==255) pos++;
      if(pos===size) fail();
      let marker=pos+1;
      while(marker<size&&bytes[marker]===255)marker++;
      if(marker===size)fail();
      if(bytes[marker]===0 || (bytes[marker]>=208&&bytes[marker]<=215)) {pos=marker+1;continue;}
      inScan=false;
    }
    if(bytes[pos++]!==255)fail();
    while(pos<size&&bytes[pos]===255)pos++;
    if(pos>=size)fail();
    const marker=bytes[pos++];
    if(marker===217) {
      if(!frame||!scans||pos!==size)fail();
      return frame;
    }
    if(++segments>1024||pos+2>size)fail();
    const length=u16(pos),start=pos+2,end=pos+length;
    if(length<2||end>size)fail();
    if(marker===224) {
      // Only plain JFIF, with no embedded thumbnail or other APP metadata.
      if(jfif||frame||length!==16||bytes[start]!==74||bytes[start+1]!==70||bytes[start+2]!==73||bytes[start+3]!==70||bytes[start+4]!==0||bytes[start+12]!==0||bytes[start+13]!==0)fail();
      jfif=true;
    } else if(marker===192||marker===194) {
      if(frame||length<11||bytes[start]!==8)fail();
      const height=u16(start+1),width=u16(start+3),components=bytes[start+5];
      if(!width||!height||width>4096||height>4096||![1,3].includes(components)||length!==8+3*components)fail();
      frame={width,height,progressive:marker===194,components};
    } else if(marker===218) {
      if(!frame||length<8)fail();
      const components=bytes[start];
      if(!components||components>frame.components||length!==6+2*components||++scans>128)fail();
      inScan=true;
    } else if(![196,219,221].includes(marker)) fail();
    pos=end;
  }
  fail();
}
