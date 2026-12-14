export function cleanImportedCourseName(name: string): string {
  const unmarked = name.replace(/^[*＊★☆\s]+|[*＊★☆\s]+$/g, '');
  return unmarked
    .replace(/(?:\s*(?:[_＿]\s*[0-9０-９]{1,3}|[（(]\s*[0-9０-９]+\s*[）)]))+$/, '')
    .replace(/(\p{Script=Han})\s*[A-Za-zＡ-Ｚａ-ｚ]$/u, '$1')
    .trim() || unmarked;
}

export function cleanImportedTeacherName(teacher: string): string {
  return teacher
    .replace(/[*＊★☆]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([、，,；;])/g, '$1')
    .trim();
}
