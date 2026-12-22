declare module 'virtual:guidance' {
  type Index = Readonly<Record<string, string | undefined>>
  const excerpts: { en: Index; de: Index }
  export const images: Index
  export default excerpts
}
