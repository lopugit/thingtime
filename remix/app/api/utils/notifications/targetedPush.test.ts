import assert from 'node:assert/strict';
import test from 'node:test';
import {createCanonicalDeviceAlertSender,createDeviceWakeSender} from './apns';
const device={id:'exact-registration',ownerId:'owner',token:'fixture-token',platform:'ios' as const,environment:'sandbox' as const,topic:'com.thingtime.appletime',updatedAt:new Date()};
const message={notificationId:'notification',title:'Find phone',message:'Please return it',sound:null};
test('targeted push sends to exactly the verified registration, never user fan-out',async()=>{
 const calls:any[]=[];const sender=createCanonicalDeviceAlertSender({token:()=> 'fixture-auth',send:async(_token,actual,payload)=>{assert.equal(actual,device);calls.push(payload);return{status:200,reason:null};},remove:async()=>{}});
 const result=await sender(device,message);assert.equal(result.status,'provider-accepted');assert.equal(calls.length,1);assert.equal('sound' in calls[0].aps,false);assert.equal('played' in result,false);
 await assert.rejects(sender(device,{...message,sound:'../external.caf'}),/Invalid prepared/);assert.equal(calls.length,1);
});
test('unconfigured provider makes no request and invalid registrations retire only themselves',async()=>{
 let sent=0;const removed:string[]=[];const dependencies={token:()=>null,send:async()=>{sent++;return{status:410,reason:'Unregistered'};},remove:async(id:string)=>{removed.push(id);}};
 assert.equal((await createCanonicalDeviceAlertSender(dependencies)(device,message)).status,'unconfigured');assert.equal(sent,0);
 assert.equal((await createCanonicalDeviceAlertSender({...dependencies,token:()=> 'fixture'})(device,{...message,sound:'default'})).status,'rejected');assert.equal(sent,1);assert.deepEqual(removed,[device.id]);
});
test('a location request is a silent push to one phone, and a dead registration is removed',async()=>{
 const sent:any[]=[],removed:string[]=[];let answer:any={status:200,reason:null};
 const wake=createDeviceWakeSender({token:()=>'fixture',send:async(...args:any[])=>{sent.push(args);return answer;},remove:async(id:string)=>{removed.push(id);}} as any);
 assert.equal(await wake(device,'location-request'),'sent');
 assert.deepEqual(sent[0].slice(1),[device,{aps:{'content-available':1},type:'location-request'},'location-request:exact-registration','background']);
 answer={status:429,reason:'TooManyRequests'};assert.equal(await wake(device,'location-request'),'refused');assert.deepEqual(removed,[]);
 answer={status:410,reason:'Unregistered'};assert.equal(await wake(device,'location-request'),'unreachable');assert.deepEqual(removed,[device.id]);
 assert.equal(await createDeviceWakeSender({token:()=>null,send:async()=>{throw new Error('must not send');},remove:async()=>{}} as any)(device,'location-request'),'unreachable');
});
