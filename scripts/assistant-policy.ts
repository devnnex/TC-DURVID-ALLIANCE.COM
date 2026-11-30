export const defaultFreeAssistantModel='nvidia/nemotron-3.5-super-vl:free';
export type AssistantModel={id:string;pricing?:Record<string,string|number>;supported_parameters?:string[];reasoning?:{mandatory?:boolean}};

export function validateFreeAssistantModel(id:string,models:AssistantModel[]){
 if(!/^[a-z0-9._/-]+:free$/i.test(id))throw Error('Olivia solo admite modelos :free. Los modelos de pago están bloqueados.');
 const model=models.find(entry=>entry.id===id);
 if(!model)throw Error('El modelo gratuito configurado no está disponible en OpenRouter.');
 const pricing=model.pricing;
 if(!pricing||!Object.hasOwn(pricing,'prompt')||!Object.hasOwn(pricing,'completion')||Object.values(pricing).some(value=>String(value).trim()===''||!Number.isFinite(Number(value))||Number(value)!==0))throw Error('El modelo debe tener precio cero en todos sus conceptos de facturación.');
 if(!model.supported_parameters?.includes('structured_outputs')||model.reasoning?.mandatory)throw Error('El modelo gratuito necesita salida estructurada y razonamiento opcional.');
 return model;
}
