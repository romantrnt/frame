/** Vite sets the project subdirectory for Pages. Node also imports the seed. */
export const publicPath = (file: string) => (import.meta.env?.BASE_URL || '/') + file;
