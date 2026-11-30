import {describe,it,expect} from 'vitest';
import {validateFreeAssistantModel,defaultFreeAssistantModel,type AssistantModel} from '../scripts/assistant-policy.js';
const model:AssistantModel={id:defaultFreeAssistantModel,pricing:{prompt:'0',completion:'0'},supported_parameters:['structured_outputs'],reasoning:{mandatory:false}};
const invalidPrices:Array<Record<string,string>>=[{prompt:'0.0001',completion:'0'},{prompt:'0',completion:'0',request:'0.01'},{prompt:'0',completion:'0',web_search:'1'},{prompt:'0'},{prompt:'',completion:'0'},{prompt:'NaN',completion:'0'}];
describe('Política de coste cero de Olivia',()=>{
 it('admite un modelo gratuito disponible con todos los precios en cero',()=>{
  expect(validateFreeAssistantModel(model.id,[model])).toBe(model);
 });
 it.each(['openai/gpt-4.1','openrouter/auto','openrouter/free','nvidia/nemotron-3.5-super-vl'])('bloquea selección sin variante gratuita explícita: %s',id=>{
  expect(()=>validateFreeAssistantModel(id,[{...model,id}])).toThrow();
 });
 it.each(invalidPrices)('bloquea conceptos de pago o precios incompletos: %j',pricing=>{
  expect(()=>validateFreeAssistantModel(model.id,[{...model,pricing}])).toThrow();
 });
 it('bloquea un modelo retirado o incompatible con el formato de respuesta',()=>{
  expect(()=>validateFreeAssistantModel(model.id,[])).toThrow();
  expect(()=>validateFreeAssistantModel(model.id,[{...model,supported_parameters:[]}])).toThrow();
  expect(()=>validateFreeAssistantModel(model.id,[{...model,reasoning:{mandatory:true}}])).toThrow();
 });
});
