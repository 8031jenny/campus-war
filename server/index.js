import { createServer } from 'node:http';
import { createReadStream, stat } from 'node:fs';
import { dirname, extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { attachRooms } from './rooms.js';

const dist=resolve(dirname(fileURLToPath(import.meta.url)),'../dist');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.glb':'model/gltf-binary','.ico':'image/x-icon'};

export function createGameServer(options={}){
  const http=createServer((request,response)=>{
    let pathname;try{pathname=new URL(request.url,'http://localhost').pathname;}catch{response.writeHead(400);response.end();return;}
    if(pathname==='/health'){response.writeHead(200,{'Content-Type':'application/json'});response.end('{"ok":true}');return;}
    let file;
    try{file=resolve(dist,`.${pathname==='/'?'/index.html':decodeURIComponent(pathname)}`);}catch{response.writeHead(400);response.end();return;}
    const local=relative(dist,file);
    if(local.startsWith('..')||/^[a-z]:/i.test(local)){response.writeHead(403);response.end();return;}
    stat(file,(error,info)=>{
      if(error||!info.isFile()){response.writeHead(404);response.end('Not found');return;}
      response.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Content-Length':info.size,
        'Cache-Control':extname(file)==='.html'?'no-cache':'public, max-age=3600'});
      if(request.method==='HEAD'){response.end();return;}
      const stream=createReadStream(file);stream.on('error',()=>response.destroy());stream.pipe(response);
    });
  });
  const io=new Server(http,{maxHttpBufferSize:64*1024});
  const roomManager=attachRooms(io,options);
  return {http,io,...roomManager,close(){roomManager.dispose();return new Promise(resolve=>io.close(resolve));}};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const port=Number(process.env.PORT??3000);
  const game=createGameServer({publicUrl:process.env.PUBLIC_URL??null});
  game.http.listen(port,'0.0.0.0',()=>console.log(`Campus War online server: http://localhost:${port}`));
}
