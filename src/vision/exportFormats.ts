import type { ExportFormat, ImageFrame } from './types';

function escapeXml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function exportPascalVOC(frame: ImageFrame): string {
  const objectsXml = frame.boxes
    .map((box) => {
      const xmin = Math.max(0, Math.round(box.rect.x));
      const ymin = Math.max(0, Math.round(box.rect.y));
      const xmax = Math.min(frame.width, Math.round(box.rect.x + box.rect.w));
      const ymax = Math.min(frame.height, Math.round(box.rect.y + box.rect.h));
      const xyXml = (box.featurePoints ?? []).map(
        ([px, py]) =>
          `    <xypoint>\n      <x>${Math.round(px)}</x>\n      <y>${Math.round(py)}</y>\n    </xypoint>`,
      );
      return [
        '  <object>',
        `    <name>${escapeXml(box.label)}</name>`,
        '    <pose>Unspecified</pose>',
        `    <truncated>${box.truncated ? 1 : 0}</truncated>`,
        `    <difficult>${box.difficult ? 1 : 0}</difficult>`,
        '    <bndbox>',
        `      <xmin>${xmin}</xmin>`,
        `      <ymin>${ymin}</ymin>`,
        `      <xmax>${xmax}</xmax>`,
        `      <ymax>${ymax}</ymax>`,
        '    </bndbox>',
        ...xyXml,
        '  </object>',
      ].join('\n');
    })
    .join('\n');

  return [
    '<annotation>',
    '  <folder>X600_Dataset</folder>',
    `  <filename>${escapeXml(frame.name)}</filename>`,
    '  <source>',
    '    <database>HPLabel 3.3 - Hop Phat X600</database>',
    '  </source>',
    '  <size>',
    `    <width>${frame.width}</width>`,
    `    <height>${frame.height}</height>`,
    '    <depth>3</depth>',
    '  </size>',
    `  <verified>${frame.verified ? 'yes' : 'no'}</verified>`,
    objectsXml,
    '</annotation>',
  ]
    .filter(Boolean)
    .join('\n');
}

export function exportYOLO(frame: ImageFrame, classes: string[]): string {
  const lines = frame.boxes.map((box) => {
    const classIdx = Math.max(0, classes.indexOf(box.label));
    const cx = (box.rect.x + box.rect.w / 2) / frame.width;
    const cy = (box.rect.y + box.rect.h / 2) / frame.height;
    const nw = box.rect.w / frame.width;
    const nh = box.rect.h / frame.height;
    return `${classIdx} ${cx.toFixed(6)} ${cy.toFixed(6)} ${nw.toFixed(6)} ${nh.toFixed(6)}`;
  });
  return lines.join('\n');
}

export function exportYOLOOBB(frame: ImageFrame, classes: string[]): string {
  const lines = frame.boxes.map((box) => {
    const classIdx = Math.max(0, classes.indexOf(box.label));
    const pts = box.obb ?? [
      [box.rect.x, box.rect.y],
      [box.rect.x + box.rect.w, box.rect.y],
      [box.rect.x + box.rect.w, box.rect.y + box.rect.h],
      [box.rect.x, box.rect.y + box.rect.h],
    ];
    const coords = pts
      .flatMap(([px, py]) => [
        Math.max(0, Math.min(1, px / frame.width)).toFixed(6),
        Math.max(0, Math.min(1, py / frame.height)).toFixed(6),
      ])
      .join(' ');
    return `${classIdx} ${coords}`;
  });
  return lines.join('\n');
}

export function exportCreateML(frame: ImageFrame): string {
  const payload = [
    {
      image: frame.name,
      annotations: frame.boxes.map((box) => ({
        label: box.label,
        coordinates: {
          x: Math.round(box.rect.x + box.rect.w / 2),
          y: Math.round(box.rect.y + box.rect.h / 2),
          width: Math.round(box.rect.w),
          height: Math.round(box.rect.h),
        },
      })),
    },
  ];
  return JSON.stringify(payload, null, 2);
}

export function formatAnnotationOutput(
  frame: ImageFrame,
  format: ExportFormat,
  classes: string[],
): { content: string; extension: string; mimeType: string } {
  switch (format) {
    case 'PascalVOC':
      return { content: exportPascalVOC(frame), extension: '.xml', mimeType: 'application/xml' };
    case 'YOLO':
      return { content: exportYOLO(frame, classes), extension: '.txt', mimeType: 'text/plain' };
    case 'YOLO-OBB':
      return {
        content: exportYOLOOBB(frame, classes),
        extension: '_obb.txt',
        mimeType: 'text/plain',
      };
    case 'CreateML':
      return {
        content: exportCreateML(frame),
        extension: '.json',
        mimeType: 'application/json',
      };
  }
}
