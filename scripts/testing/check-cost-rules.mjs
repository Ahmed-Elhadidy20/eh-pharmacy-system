import fs from 'node:fs';
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { planCostMigration } from './private-costs.mjs';
import { rehearseCostMigration } from './cost-migration-runner.mjs';
const env = await initializeTestEnvironment({projectId:'demo-pharmacy-permissions',firestore:{host:'127.0.0.1',port:8089,rules:fs.readFileSync('firestore.rules','utf8')}});
const s='stores/store-a';
const stock={id:'received',itemId:'i',batchNo:'lot',expiry:'2027-12-01',qty:3,createdAt:'2026-12-15'};
let checks=0;
const yes=async p=>{await assertSucceeds(p);checks++};
const no=async p=>{await assertFails(p);checks++};
try {
 await env.withSecurityRulesDisabled(async c=>{
  const db=c.firestore();const seed={
   'users/admin':{role:'admin',active:true,storeId:'store-a'},
   'users/cashier':{role:'cashier',active:true,storeId:'store-a'},
   'users/receive':{role:'cashier',perms:['receive'],active:true,storeId:'store-a'},
   'users/viewer':{role:'viewer',active:true,storeId:'store-a'},
   'users/inactive':{role:'cashier',active:false,deleted:true,storeId:'store-a'},
   'users/foreign':{role:'admin',active:true,storeId:'store-b'},
   [`${s}/settings/main`]:{settings:{discountLimitPercent:10},invoiceSeq:1},
   [`${s}/settings/backup-part`]:{kind:'backupPart',data:'synthetic'},
   [`${s}/purchases/p`]:{total:15},[`${s}/audit/a`]:{action:'item.price'},[`${s}/unlisted/u`]:{a:1},
   [`${s}/items/i`]:{id:'i',sellPrice:15},[`${s}/items/legacy`]:{id:'legacy',sellPrice:15,buyPrice:7},[`${s}/invoices/old`]:{lines:[{qty:2,cost:7,price:15}]},[`${s}/batches/sellable`]:{id:'sellable',itemId:'i',qty:5},
   [`${s}/privateCosts/i`]:{buyPrice:10},[`${s}/stocktakes/st`]:{cost:4},
  }; for (const [key,v] of Object.entries(seed)) await setDoc(doc(db,key),v);
 });
 const get=u=>env.authenticatedContext(u).firestore();
 const ca=get('cashier'), ad=get('admin'), ro=get('receive'), vi=get('viewer'), of=get('foreign'), inactive=get('inactive');
 const ref=(db,seg)=>doc(db,`${s}/${seg}`);
 await yes(getDoc(ref(ca,'items/i')));
 await yes(getDoc(ref(ca,'settings/main')));
 await yes(getDoc(ref(ad,'privateCosts/i')));
 await yes(getDocs(collection(ad,`${s}/purchases`)));
 await yes(getDoc(ref(ad,'settings/backup-part')));
 for (const path of ['privateCosts/i','settings/backup-part','purchases/p','audit/a','stocktakes/st','unlisted/u']) await no(getDoc(ref(ca,path)));
 for (const db of [of,inactive]) await no(getDoc(ref(db,'items/i')));
 await no(updateDoc(doc(ca,'users/cashier'),{role:'admin'}));
 await no(getDoc(doc(ca,'users/admin')));
 await no(updateDoc(doc(ad,'users/admin'),{active:false}));
 await no(deleteDoc(doc(ad,'users/cashier')));
 await yes(updateDoc(doc(ad,'users/viewer'),{active:false,deleted:true,deletedAt:'2026-12-15',deletedBy:'admin'}));
 await no(getDoc(ref(vi,'items/i')));
 await no(setDoc(ref(ca,'items/new'),{id:'new',sellPrice:2}));
 await no(setDoc(ref(ca,'purchases/new'),{total:2}));
 await no(deleteDoc(ref(ca,'items/i')));
 await no(setDoc(ref(ca,'batches/leak'),{...stock,id:'leak',buyPrice:10}));
 await no(setDoc(ref(ca,'batches/noDate'),{...stock,id:'noDate',expiry:''}));
 await no(setDoc(ref(ca,'batches/badDate'),{...stock,id:'badDate',expiry:'2027-02-30'}));
 await no(setDoc(ref(ca,'batches/expired'),{...stock,id:'expired',expiry:'2020-01-01'}));
 await no(setDoc(ref(ca,'audit/receive-cost'),{action:'stock.receive',userId:'cashier',amount:4}));
 await no(updateDoc(ref(ca,'batches/sellable'),{qty:6}));
 const receive=writeBatch(ca);receive.set(ref(ca,'batches/received'),stock);receive.set(ref(ca,'audit/received'),{action:'stock.receive',userId:'cashier'});await yes(receive.commit());
 const sale={costSchema:2,subtotal:20,discount:0,total:20,userId:'cashier',lines:[{itemId:'i',qty:1,price:20}]};
 const sell=writeBatch(ca);sell.update(ref(ca,'batches/sellable'),{qty:4});sell.update(ref(ca,'settings/main'),{invoiceSeq:2});sell.set(ref(ca,'invoices/sale'),sale);sell.set(ref(ca,'audit/sale'),{action:'sale',userId:'cashier',amount:20});await yes(sell.commit());
 await no(setDoc(ref(ro,'invoices/noSale'),{...sale,userId:'receive'}));
 const {costSchema, ...staleSale}=sale; await no(setDoc(ref(ca,'invoices/staleClient'),staleSale));
 await yes(setDoc(ref(ro,'batches/receiveOnly'),{...stock,id:'receiveOnly'}));
 const snapshot=await getDoc(ref(ad,'batches/sellable'));assert.equal(snapshot.data().qty,4);
 const plan=planCostMigration({ items:[{id:'legacy',sellPrice:15,buyPrice:7}], batches:[], invoices:[{id:'old',lines:[{qty:2,cost:7,price:15}]}] });
 await assert.rejects(()=>rehearseCostMigration(ad,'example.invalid','store-a',plan));
 assert.deepEqual(await rehearseCostMigration(ad,'127.0.0.1','store-a',plan),{migrated:2,alreadyClean:0});
 assert.deepEqual(await rehearseCostMigration(ad,'127.0.0.1','store-a',plan),{migrated:0,alreadyClean:2});
 const migrated=await getDoc(ref(ca,'items/legacy')); assert.equal(migrated.data().buyPrice,undefined);assert.equal(migrated.data().sellPrice,15);
 const archive=await getDoc(ref(ad,'privateCosts/items:legacy'));assert.equal(archive.data().buyPrice,7);
 await no(getDoc(ref(ca,'privateCosts/items:legacy')));
 await no(getDoc(ref(ca,'privateCosts/invoices:old')));
 const after=await getDoc(ref(ca,'invoices/old')); assert.deepEqual(after.data().lines,[{qty:2,price:15}]);
 const oldCost=await getDoc(ref(ad,'privateCosts/invoices:old')); assert.deepEqual(oldCost.data().unitCosts,[7]);
 console.log(`PASS ${checks}: admin, cashier sell/receive, receive-only, revoked viewer, cross-store, private costs and backups, prohibited writes.`);
} finally {await env.cleanup()}
