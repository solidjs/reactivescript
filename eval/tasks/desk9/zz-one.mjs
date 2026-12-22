// Runs only the overlap tests named in T, split by |: T="a|b" node harness/test.mjs <desk> tasks/desk9/zz-one.mjs
import all from "./hidden-overlap-srv.mjs";
export default all.filter(t => process.env.T.split("|").includes(t.name));
