import { IncidentController } from './incident.controller';
import { IncidentService } from './incident.service';
import { IncidentEntity } from '../../data-access/incident.entity';

describe('IncidentController', () => {
  let controller: IncidentController;
  let incidentService: jest.Mocked<
    Pick<IncidentService, 'getIncidents' | 'resolveIncident'>
  >;

  const incident = Object.assign(new IncidentEntity(), {
    id: 1,
    status: 'resolved',
  });

  beforeEach(() => {
    incidentService = {
      getIncidents: jest.fn().mockResolvedValue([incident]),
      resolveIncident: jest.fn().mockResolvedValue(incident),
    };
    controller = new IncidentController(
      incidentService as unknown as IncidentService,
    );
  });

  it('getIncidents chuyển thẳng cho service', async () => {
    await expect(controller.getIncidents()).resolves.toEqual([incident]);
    expect(incidentService.getIncidents).toHaveBeenCalled();
  });

  it('resolveIncident truyền đúng id', async () => {
    await expect(controller.resolveIncident(1)).resolves.toBe(incident);
    expect(incidentService.resolveIncident).toHaveBeenCalledWith(1);
  });
});
