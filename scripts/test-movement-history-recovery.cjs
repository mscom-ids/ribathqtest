// Local UI regression. All API traffic is mocked; no live records are modified.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'C:/Users/swabe/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const origin=process.env.MOVEMENT_HISTORY_TEST_ORIGIN||'http://127.0.0.1:3013';
assert(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 await context.addCookies([{name:'auth_token',value:`preview.${Buffer.from(JSON.stringify({role:'admin'})).toString('base64')}.test`,url:origin,httpOnly:true}]);
 let mode='error',requests=0;const errors=[];
 await context.route('**/*',async route=>{const request=route.request(),url=new URL(request.url());
  if(url.pathname.startsWith('/api/')){
   if(url.pathname==='/api/leaves'){
    requests++;
    if(mode==='error')return route.fulfill({status:500,json:{success:false,error:'Failed'}});
    if(mode==='rejected')return route.fulfill({json:{success:false,error:'Unavailable'}});
    const leaves=mode==='empty'?[]:[{id:'leave-history-test',student_name:'History Test Student',student_adm_no:'R900',school_standard:'8th',leave_type:'institutional',status:'outside',start_datetime:'2026-11-26T08:00:00Z',actual_exit_datetime:'2026-11-26T08:00:00Z',scheduled_start_datetime:'2026-11-26T09:00:00Z',end_datetime:'2026-11-29T13:00:00Z',exit_status:'early'}];
    return route.fulfill({json:{success:true,leaves,pagination:{total:leaves.length}}});
   }
   if(url.pathname.endsWith('/auth/me'))return route.fulfill({json:{success:true,user:{id:'history-test-admin',name:'Test Admin',role:'admin'}}});
   assert(['GET','HEAD'].includes(request.method()),'UI test must not change data');
   return route.fulfill({json:{success:true,students:[],staff:[],notifications:[],data:[]}});
  }
  if(url.origin!==new URL(origin).origin)return route.abort();return route.continue();
 });
 const page=await context.newPage();page.setDefaultTimeout(90000);page.on('pageerror',error=>errors.push(error.message));
 await page.goto(origin+'/admin/leaves');
 await page.getByRole('button',{name:'History',exact:true}).click();
 const alert=page.getByRole('alert').filter({hasText:'Unable to load movement history'});
 await alert.waitFor();assert.equal(await page.getByText('No movement history found',{exact:true}).count(),0,'500 cannot masquerade as an empty history');
 const initialRequests=requests;mode='success';await page.getByRole('button',{name:'Retry',exact:true}).click();
 await page.getByText('History Test Student',{exact:true}).waitFor();assert.equal(requests,initialRequests+1,'Retry must bypass the cached failure');
 await page.getByText('Early Exit',{exact:true}).waitFor();assert.equal(await alert.count(),0);
 mode='error';await page.getByPlaceholder('Search student, ID, or batch...').fill('new-query');await alert.waitFor();
 assert.equal(await page.getByText('History Test Student',{exact:true}).count(),0,'Old rows must not appear to match a failed search');
 mode='rejected';await page.getByRole('button',{name:'Retry',exact:true}).click();
 await alert.waitFor();assert.equal(await page.getByText('No movement history found',{exact:true}).count(),0,'success:false must be an error too');
 mode='empty';await page.getByRole('button',{name:'Retry',exact:true}).click();
 await page.getByText('No movement history found',{exact:true}).waitFor();assert.equal(await alert.count(),0,'A successful empty response clears the error');
 assert.deepEqual(errors,[]);console.log('Movement history recovery passed: server error, successful retry, early exit display, failed search hides stale rows, rejected payload, and true empty state. All API calls mocked.');
 await context.close();
}finally{await browser.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
