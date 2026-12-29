// Canonical local file container mapping. Container acceptance is independent
// of decoder/codec availability in a particular browser or game runtime.
const table={
 image:{png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',avif:'image/avif',bmp:'image/bmp',ico:'image/x-icon',tif:'image/tiff',tiff:'image/tiff',heic:'image/heic',heif:'image/heif'},
 audio:{mp3:'audio/mpeg',wav:'audio/wav',wave:'audio/wav',ogg:'audio/ogg',oga:'audio/ogg',opus:'audio/ogg',flac:'audio/flac',aac:'audio/aac',m4a:'audio/mp4',mp4:'audio/mp4',weba:'audio/webm',webm:'audio/webm',aif:'audio/aiff',aiff:'audio/aiff',wma:'audio/x-ms-wma'},
 video:{mp4:'video/mp4',m4v:'video/mp4',mov:'video/quicktime',webm:'video/webm',mkv:'video/x-matroska',avi:'video/x-msvideo',ogv:'video/ogg',ogg:'video/ogg',mpg:'video/mpeg',mpeg:'video/mpeg',ts:'video/mp2t',mts:'video/mp2t',m2ts:'video/mp2t',wmv:'video/x-ms-wmv'}
};
export const mediaExtension=filename=>typeof filename==='string'&&filename.includes('.')?filename.split('.').at(-1).toLowerCase():'';
export const mediaMime=(kind,filename)=>{const ext=mediaExtension(filename);return typeof kind==='string'&&Object.hasOwn(table,kind)&&Object.hasOwn(table[kind],ext)?table[kind][ext]:null;};
export const mediaKinds=filename=>Object.keys(table).filter(kind=>mediaMime(kind,filename));
