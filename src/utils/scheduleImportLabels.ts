const TRAILING_NOISE_RE =
  /(?:\s*(?:[_＿]\s*[0-9０-９]{1,3}|[（(]\s*[0-9０-９]+\s*[）)]|[*＊★☆]+))+$/;

export function cleanImportedCourseName(name: string): string {
  const unmarked = name.replace(/^[*＊★☆\s]+|[*＊★☆\s]+$/g, '');
  let cleaned = unmarked;
  for (let i = 0; i < 3; i++) {
    const prev = cleaned;
    cleaned = cleaned
      .replace(TRAILING_NOISE_RE, '')
      .replace(
        /(\p{Script=Han})(?:\s*(?:[_＿]\s*[0-9０-９]{1,3}|[（(]\s*[0-9０-９]+\s*[）)]|[*＊★☆]+))*\s*[A-Za-zＡ-Ｚａ-ｚ]$/u,
        '$1'
      )
      .trim();
    if (cleaned === prev) break;
  }
  return cleaned || unmarked;
}

export function cleanImportedTeacherName(teacher: string): string {
  return teacher
    .replace(/[*＊★☆]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([、，,；;])/g, '$1')
    .trim();
}

export function cleanImportedExamTitle(title: string): string {
  const unmarked = title.replace(/^[*＊★☆\s]+|[*＊★☆\s]+$/g, '');
  const cleaned = unmarked
    .replace(/^(?:[（(]\s*[A-Za-z0-9-]{2,}\s*[）)]\s*)+/, '')
    .replace(TRAILING_NOISE_RE, '')
    .trim();
  return cleaned || unmarked;
}
