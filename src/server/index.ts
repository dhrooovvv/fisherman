import {createServer, getServerPort, context} from '@devvit/server';
import {reddit} from '@devvit/reddit';
type Request={method?:string;url?:string};
type Response={setHeader(name:string,value:string):unknown;writeHead(status:number):unknown;end(body:string):unknown};

// Internal routes are invoked by Reddit's moderator menu, not by the web client.
createServer(async (req:Request,res:Response)=>{
  res.setHeader('Content-Type','application/json');
  if(req.method!=='POST'||req.url!=='/internal/menu/post-create'){
    res.writeHead(404);res.end(JSON.stringify({error:'not found'}));return;
  }
  try{
    if(!context.subredditName)throw new Error('Missing subreddit context');
    const post=await reddit.submitCustomPost({
      subredditName:context.subredditName,
      title:'Slackwater · a quiet fishing lagoon',
      entry:'default',
      textFallback:{text:'Row a cozy boat, catch fish, and build your fleet. Open this post to go fishing.'},
    });
    res.end(JSON.stringify({navigateTo:new URL(post.permalink,'https://www.reddit.com').href}));
  }catch(error){
    console.error('Could not create fishing game post',error);
    res.end(JSON.stringify({showToast:'Could not create the fishing game. Check the Devvit logs and try again.'}));
  }
}).listen(getServerPort());
