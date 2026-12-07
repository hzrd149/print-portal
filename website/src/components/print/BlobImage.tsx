export interface BlobImageProps {
  bytes: Uint8Array<ArrayBuffer>;
  type: string;
  className?: string;
}

/** An image drawn from bytes in memory, through a `blob:` URL that lives exactly as long as the element. */
export function BlobImage({ bytes, type, className }: BlobImageProps) {
  return (
    <img
      alt=""
      draggable={false}
      className={className}
      ref={(img) => {
        if (!img) return;
        const url = URL.createObjectURL(new Blob([bytes], { type }));
        img.src = url;
        return () => URL.revokeObjectURL(url);
      }}
    />
  );
}
