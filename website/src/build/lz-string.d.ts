// lz-string 1.5.0 names a typings file its npm package does not ship.
declare module 'lz-string' {
  const LZString: {
    compressToEncodedURIComponent(input: string): string;
    decompressFromEncodedURIComponent(input: string): string | null;
  };
  export default LZString;
}
