// Example only. Set AGENT_URL to a trusted agent server implementing these two routes.
async function ask(path,signal,body){
 const res=await fetch(new URL(path,process.env.AGENT_URL),{signal,redirect:'error',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 if(!res.ok)throw Error('Agent HTTP '+res.status);
 return res.json();
}
export async function models(signal){return (await ask('/models',signal)).models}
export async function reply({model,prompt,signal,first}){
 const response=await ask('/reply',signal,{model,prompt});
 first();return {text:response.text,actual:response.model};
}
