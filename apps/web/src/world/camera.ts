export type CameraAction = 'home' | 'north' | 'in' | 'out' | 'left' | 'right' | 'up' | 'down';
export type CameraCommand = { action: CameraAction; serial: number };
