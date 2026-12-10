import {describe,expect,it} from "vitest";
import {authenticatorQrImage} from "../src/auth/qrImage";
const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect fill="#000" width="10" height="10"/></svg>';
describe("authenticator QR image",()=>{
  it("encodes raw SDK SVG and both UTF-8 data URI spellings without losing color fragments",()=>{
    for(const value of [svg,"data:image/svg+xml;utf8,"+svg,"data:image/svg+xml;utf-8,"+svg,"data:image/svg+xml,"+encodeURIComponent(svg)]){
      const url=authenticatorQrImage(value);
      expect(url).toBe("data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg));
      expect(url).toContain("%23000");
    }
  });
  it("keeps bounded base64 image data and rejects external URLs or malformed media",()=>{
    const base64=Buffer.from(svg).toString("base64");
    expect(authenticatorQrImage("data:image/svg+xml;base64,"+base64)).toBe("data:image/svg+xml;base64,"+base64);
    for(const invalid of ["https://example.test/qr","javascript:alert(1)","data:text/html,<svg></svg>","data:image/svg+xml,%XX","data:image/svg+xml;base64,","<svg>","x".repeat(65537),null])expect(authenticatorQrImage(invalid)).toBeUndefined();
  });
});
