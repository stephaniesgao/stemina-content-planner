import {test} from "node:test";
import assert from "node:assert/strict";
import {createPagesApi} from "../pages-data.mjs";
import {refreshSnapshot} from "../snapshot.mjs";
import {readFileSync} from "node:fs";
test("the repository ships verified public data for a clean Pages build",()=>{
  const data=JSON.parse(readFileSync(new URL("../public/data/instagram.json",import.meta.url),"utf8"));
  assert.ok(data.posts.length>0);
  assert.ok(data.posts.every(post=>/^https:\/\/www\.instagram\.com\/stemina\.stmn\/(reel|p)\/[\w-]+\/$/.test(post.permalink)));
  assert.ok(data.instagram.url.includes("stemina.stmn"));
});
test("Pages shares cached snapshots, allows manual reload, and rejects writes",async()=>{
  let calls=0;
  const snapshot={posts:[{id:"reel"}],instagram:{followers:226}};
  const api=createPagesApi("/stemina-content-planner/",async url=>{
    assert.ok(url.startsWith("/stemina-content-planner/data/instagram.json?"));
    calls++;return {ok:true,json:async()=>snapshot};
  },()=>1000);
  const [posts,stats]=await Promise.all([api("/posts"),api("/instagram")]);
  assert.equal(posts.length,1);assert.equal(stats.followers,226);assert.equal(calls,1);
  await api("/instagram?refresh=1");assert.equal(calls,2);
  await assert.rejects(api("/posts",{method:"POST"}),{status:405});
});
test("failed public sources retain verified data and original check times",async()=>{
  const old={id:"a",date:"2026-11-23",format:"Reel",permalink:"https://www.instagram.com/stemina.stmn/reel/a/",publicViews:"100",updatedAt:"old"};
  const snapshot=await refreshSnapshot({posts:[old],instagram:{followers:226,checkedAt:"old",mediaCheckedAt:"old"}},{
    counts:async stats=>({...stats,stale:true,countsWarning:"Unavailable"}),
    publications:async()=>{throw new Error("Unavailable");},now:()=>"new",
  });
  assert.deepEqual(snapshot.posts,[old]);assert.equal(snapshot.instagram.checkedAt,"old");
  assert.equal(snapshot.instagram.mediaCheckedAt,"old");assert.ok(snapshot.instagram.mediaWarning);
});
test("publications update independently of unavailable profile counts and preserve prior views",async()=>{
  const old={id:"a",date:"2026-11-23",format:"Reel",permalink:"https://www.instagram.com/stemina.stmn/reel/a/",publicViews:"100",publicViewsCheckedAt:"old",updatedAt:"old"};
  const snapshot=await refreshSnapshot({posts:[old],instagram:{followers:226,checkedAt:"old"}},{
    counts:async stats=>({...stats,stale:true}),
    publications:async()=>({media:[{...old,publicViews:""},{id:"b",date:"2026-11-28",format:"Reel"}],profileText:"999 followers 3 following"}),now:()=>"new",
  });
  assert.equal(snapshot.posts.length,2);assert.equal(snapshot.instagram.followers,226);
  assert.equal(snapshot.posts.find(post=>post.id==="a").publicViews,"100");
  assert.equal(snapshot.instagram.mediaCheckedAt,"new");
});
