// Host clients may run several productions concurrently. Bound the number
// of live attempts per client/route, not the number of stories or roles.
// A retry re-enters the queue after its delay, never holding a slot asleep.
const clients=new WeakMap()
const limit=6
export async function onModelRoute(client,selection,signal,request){
  signal?.throwIfAborted()
  const routes=clients.get(client) || new Map()
  clients.set(client,routes)
  const key=JSON.stringify([selection.provider,selection.model])
  const lane=routes.get(key) || {busy:0,queue:new Set()}
  routes.set(key,lane)
  if(lane.busy<limit)lane.busy++
  else await new Promise((resolve,reject)=>{
    const cancel=()=>{
      lane.queue.delete(accept)
      reject(signal.reason)
    }
    const accept=()=>{
      signal?.removeEventListener('abort',cancel)
      resolve()
    }
    lane.queue.add(accept)
    signal?.addEventListener('abort',cancel,{once:true})
  })
  try{
    signal?.throwIfAborted()
    return await request()
  }finally{
    const next=lane.queue.values().next().value
    if(next){
      lane.queue.delete(next)
      next()
    }else if(--lane.busy===0)routes.delete(key)
  }
}
