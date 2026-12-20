const origin='http://127.0.0.1:18765';
async function connect(){
  const view=document.getElementById('workspace'),notice=document.getElementById('offline');
  try{
    const status=await fetch(origin+'/api/status',{signal:AbortSignal.timeout(4000)});
    if(!status.ok) throw Error('offline');
    notice.hidden=true;view.hidden=false;view.src=origin+'/';
  }catch{view.hidden=true;notice.hidden=false;}
}
document.getElementById('retry').onclick=connect;
void connect();
