// Runs only the hidden tests named in T: T="name" node harness/test.mjs <desk> tasks/board/zz-one.mjs
import all from "./hidden.mjs";
export default all.filter(t => t.name === process.env.T);
