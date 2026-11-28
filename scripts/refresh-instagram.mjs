import {readFileSync,writeFileSync} from "node:fs";
import {refreshSnapshot} from "../snapshot.mjs";
const file = new URL("../public/data/instagram.json",import.meta.url);
const snapshot = await refreshSnapshot(JSON.parse(readFileSync(file,"utf8")));
writeFileSync(file,JSON.stringify(snapshot,null,2)+"\n");
if (snapshot.instagram.mediaWarning || snapshot.instagram.countsWarning) console.warn("::warning::Instagram partially unavailable; retained verified data and original check times.");
console.log(JSON.stringify({published:snapshot.posts.length,checkedAt:snapshot.instagram.checkedAt,mediaCheckedAt:snapshot.instagram.mediaCheckedAt}));
