// Compressed MusicXML: a ZIP archive that says in META-INF/container.xml which file in it is the score.
import { ArchiveWriter } from './archive';
import { FILE_KINDS } from './fileNames';

const SCORE = `score${FILE_KINDS.musicxml.extension}` as const;
const CONTAINER = `<?xml version="1.0" encoding="UTF-8"?>
<container>
  <rootfiles>
    <rootfile full-path="${SCORE}" media-type="${FILE_KINDS.musicxml.mime}"/>
  </rootfiles>
</container>
`;

export async function toMxl(xml: string): Promise<Blob> {
  const zip = new ArchiveWriter();
  // First and not compressed, so that a program can tell from the first bytes what this is.
  await zip.add('mimetype', FILE_KINDS.mxl.mime);
  await zip.add('META-INF/container.xml', CONTAINER);
  await zip.add(SCORE, xml, undefined, true);
  return zip.finish(FILE_KINDS.mxl.mime);
}
