export const getParentPath = (uri: string): string => {
  const slashIndex = uri.lastIndexOf('/')
  if (slashIndex === -1 || uri.endsWith('/')) {
    return ''
  }
  return uri.slice(0, slashIndex)
}
