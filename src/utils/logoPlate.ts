/** Whether a logo needs a dark plate: its own pixels are so light that they vanish on white. */
export function needsDarkPlate(rgba: ArrayLike<number>): boolean {
  let light = 0;
  let weight = 0;
  let clear = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3]! / 255;
    if (alpha < 0.1) clear++;
    weight += alpha;
    light += ((0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!) / 255) * alpha;
  }
  // A picture without see-through parts brings its own background.
  return weight > 0 && clear > rgba.length / 4 / 20 && light / weight > 0.8;
}
