/** Importing an image gives its address. See `loader` in angular.json. */
declare module '*.png' {
  const url: string;
  export default url;
}
