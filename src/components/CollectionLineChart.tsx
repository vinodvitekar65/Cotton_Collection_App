import { useMemo, useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { colors } from '@/src/theme/colors';

export function CollectionLineChart({data}:{data:{label:string;weight_grams:number}[]}){
  const {width:screenWidth}=useWindowDimensions();const width=Math.max(240,screenWidth-64);const height=166;const padX=12;const padY=14;
  const [selected,setSelected]=useState<number|null>(null);
  const plotted=useMemo(()=>{
    const max=Math.max(...data.map(x=>x.weight_grams),1);
    return data.map((item,index)=>({ ...item,x:padX+(data.length<2?0:index*(width-padX*2)/(data.length-1)),y:height-padY-(item.weight_grams/max)*(height-padY*2) }));
  },[data,width]);
  if(!data.length)return <View style={{padding:14}}><Text style={{color:colors.muted,fontSize:12}}>—</Text></View>;
  const points=plotted.map(p=>`${p.x},${p.y}`).join(' ');const active=selected==null?null:plotted[selected];
  return <View>
    <Text style={{height:20,color:colors.primary,fontSize:11,fontWeight:'700',textAlign:'center'}}>{active?`${active.label} · ${(active.weight_grams/1000).toLocaleString(undefined,{maximumFractionDigits:2})} kg`:''}</Text>
    <Svg width={width} height={height}>
      {[0.25,0.5,0.75].map((fraction)=><Line key={fraction} x1={padX} x2={width-padX} y1={height-padY-(height-padY*2)*fraction} y2={height-padY-(height-padY*2)*fraction} stroke={colors.border} strokeDasharray="4 5"/>)}
      {plotted.length>1?<Polyline points={points} fill="none" stroke={colors.primary} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round"/>:null}
      {plotted.map((point,index)=><Circle key={`${point.label}-${index}`} cx={point.x} cy={point.y} r={selected===index?6:4} fill={selected===index?colors.accent:colors.primary} stroke={colors.surface} strokeWidth={2} onPress={()=>setSelected(index)} />)}
    </Svg>
    <View style={{flexDirection:'row',justifyContent:'space-between',paddingHorizontal:8}}>{plotted.filter((_,i)=>i===0||i===plotted.length-1||i%Math.ceil(plotted.length/4)===0).map(point=><Text key={point.label} style={{color:colors.muted,fontSize:9}}>{point.label.slice(5)}</Text>)}</View>
  </View>;
}
