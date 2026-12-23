/** An Excel serial date as iTop's text: days since 1899-12-30; below one, a time of day. */
export function excelDate(serial: number): string {
  const seconds = Math.round((serial - 25_569) * 86_400);
  const at = new Date(seconds * 1000);
  if (Number.isNaN(at.getTime())) return String(serial);
  const iso = at.toISOString();
  const time = iso.slice(11, 19);
  if (serial >= 0 && serial < 1) return time;
  return time === "00:00:00" ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${time}`;
}
