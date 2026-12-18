// The RGBA16F lens already uses a small alpha to mark the underside. Its
// ten mantissa bits and nine normal exponent ranges allow 96 x 96 slopes
// without a second surface attachment. All codes stay below .125 so the
// medium tests also work on the smallest positive encoding. Fetch exact
// texels before decoding. Interpolation of the packed values is invalid.
export const portPack=/* glsl */`
  float undersideCode(vec3 n){
    vec2 q=floor(clamp(n.xz*(47.5/.82)+47.5,.0,95.)+.5);
    return unpackHalf2x16(3072u+uint(q.x)+96u*uint(q.y)).x;
  }
`;
export const portUnpack=/* glsl */`
  vec3 undersideNormal(float code){
    if(code<.000244140625||code>=.125)return vec3(0.);
    uint i=(packHalf2x16(vec2(code,0.))&65535u)-3072u;
    vec2 s=(vec2(float(i%96u),float(i/96u))-47.5)*(.82/47.5);
    return vec3(s.x,sqrt(max(.01,1.-dot(s,s))),s.y);
  }
`;
