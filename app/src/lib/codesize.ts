// How wide a code is drawn: the whole box, rounded down to a whole screen pixel so that its edges are sharp.
// A module is then a little over or under a whole number of pixels, some a pixel wider than their neighbours,
// which the camera takes in its stride; rounding to whole modules instead left the width swinging with density.
export const drawnSize = (box: number, ratio: number): number => Math.floor(box * ratio) / ratio;
