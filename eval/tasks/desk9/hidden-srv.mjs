// desk9 hidden tests against a server that answers a decline's re-asks (server.mjs, 2026-12-21). Never shown to the agent.
import tests from "./hidden.mjs";
import { withServer } from "./server.mjs";
export default withServer(tests);
