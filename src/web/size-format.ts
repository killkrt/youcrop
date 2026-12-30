/** Writes a number of bytes, as in "340 kB" or "1.2 GB". */
export function formatSize(bytes: number): string {
  const units = ['kilobyte', 'megabyte', 'gigabyte', 'terabyte'];
  let size = bytes / 1000;
  let unit = 0;
  while (size >= 999.5 && unit < units.length - 1) {
    size /= 1000;
    unit += 1;
  }
  return new Intl.NumberFormat('en', {
    style: 'unit',
    unit: units[unit]!,
    maximumFractionDigits: size < 10 ? 1 : 0,
  }).format(size);
}
